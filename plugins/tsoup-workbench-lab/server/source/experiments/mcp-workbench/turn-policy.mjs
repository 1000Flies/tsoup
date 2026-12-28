export const playPolicy=`
During public setup, distinguish the original seating order from the next turn. When the human clearly reports an ordinary move already completed and legal, return setupNextPlayer with the ID of the actual next seat and playerOrder rotated to start with that seat. Preserve that cursor on later setup replies. Do not advance it for a hypothetical, incomplete move, setup action, reaction, or private remark. If a necessary choice remains unresolved, ask before advancing. Never repeat the move on Start playing.
When a declaration is unclear or appears to repeat a completed action, use phase=input, turnOwner=human, and ask only for the missing fact. Do not pass to another seat or count the action again. A reply clarifies the previous event, not an additional move.
For a newly revealed or rotated tile, separate its boundary from neighboring tiles. Map each visible space relative to a stable landmark, preserving repeated terrain types, orientation and adjacency. Record confirmed changes in observed in English even for images without printed text. Treat obscured or ambiguous spaces as unknown. Recheck relevant spaces on a fresh board image rather than copying an earlier interpretation. Before a move that depends on a space, verify its exact source, adjacency, occupancy, yield and any exceptions against the rules. Do not borrow the terrain of a nearby tile or assume a typical layout. If a necessary fact is uncertain, use a legal alternative or ask for one focused clarification. Flag conflicting evidence before spending resources. Never silently rewrite completed turns.
Physical handling by the human is implicit. Give all deterministic operations, including taking a known public card or passing dice, together with the move they support. Do not ask for a handover or an OK before making your choice.
Use observationTiming="later" only for a completed AI turn with a final draw, roll or reveal whose result cannot affect any remaining decision, reaction, legality, immediate unresolved effect, game end or player order. Give the instruction and any automatic board adjustment together. Hand over immediately using execute, with proposal, turnOwner=human for a human successor. For an unseen private draw, keep the card unknown until the next private view. Only the owner may see it. Never ask the human to tell you the face. For public results, ask to include the result with a later move if needed. Keep that fact unknown until reported. If the result matters now use input or reaction and wait. Never guess a result or expose a private hand.
Return optional public details as one line per seat, prefixed with its exact ID and a vertical bar, e.g. human|3 coins or ai-1|4 coins. Keep common notes on separate unprefixed lines. Never include secret information.
Understand the player's input in its own language, even when different from the selected output language. Preserve game terms. Use the configured game language for replies.`;

export function setupCursor(state,item,replies,order){
 if(!item.setupDiscussion||(item.audience&&item.audience!=='public'))return order;
 const seats=['human',...(state.players?.opponents||[]).map(p=>p.id)];
 if(!order&&seats.length===2&&replies.some(r=>seats.includes(r.answer.setupNextPlayer)))order=seats;
 if(!order)return null;
 const ids=new Set(replies.map(r=>r.answer.setupNextPlayer).filter(id=>order.includes(id)));
 if(ids.size!==1)return order;
 const i=order.indexOf([...ids][0]);
 return [...order.slice(i),...order.slice(0,i)];
}

function waitingForResult(state,item){
 if(item.kind!=='chat'||!item.text?.trim()||item.setupDiscussion||item.photoRegistrationOnly||item.publicChat||
    state.phase!=='input'||state.turnFlow?.owner!=='ai'||state.turnFlow.waiting!=='table'||
    state.tableFlow?.settingUp||state.tableFlow?.nextActor||
    (state.tableFlow?.actor||'ai-1')!==item.actor||
    (item.audience!=='public'&&item.audience!==item.actor)||
    (item.audience==='public'&&state.players?.opponents?.length>1))return false;
 const request=state.events.findLast(e=>e.kind!=='chat'||e.answer.chatEffect==='correction');
 return !!request&&(request.actor||'ai-1')===item.actor&&!request.answer.confirmationQuestion&&
   !request.answer.photoRequest&&!request.answer.reactionFor;
}

export function resultGuidance(state,item){
 if(!waitingForResult(state,item))return '';
 return `\nException to ordinary Chat for this message only: you are waiting for an actual physical result. If the player clearly reports that result (e.g. the die landed on one and the points were awarded), return resolvesPendingResult:true and record the confirmed result in observed. Treat it as Done — continue. Apply the pending action once, respecting effects already performed. Finish forced steps now. If done, return phase=human and turnOwner=human, or execute for new physical instructions. Follow the rules for the next turn. Never request resubmission, another roll or a separate confirmation to close the turn. Use input or reaction only for a genuinely new requirement. For questions, hypotheticals, uncertain dictation, conflicting or missing results, unrelated comments or requests merely to end the turn, omit this flag and preserve the pending action. Never invent a roll.\n`;
}

export function resolveChatResult(state,item,answer){
 if(answer.resolvesPendingResult!==true||!waitingForResult(state,item)||!answer.observed?.trim()||
    !['human','execute','input','reaction'].includes(answer.phase)||
    (['human','execute'].includes(answer.phase)&&answer.turnOwner&&answer.turnOwner!=='human'))return item;
 return {...item,kind:'continue',submittedKind:'chat',turn:{...item.turn,intent:'continue'}};
}

export function completeRoutineTurn(item,answer){
 if(answer.observationTiming!=='later'||answer.phase!=='input'||answer.turnOwner!=='ai'||!answer.proposal?.trim()||
    answer.confirmationQuestion||answer.reactionFor||answer.nextNeedsDecision===true||item.setupDiscussion||
    !['finish','next','continue','info','decline','react'].includes(item.kind))return answer;
 return {...answer,phase:'execute',turnOwner:'human'};
}

// Some models label an unresolved question as an ordinary end of turn.
// Only a fresh issue or an explicit question can override this, never an old warning.
export function holdClarification(item,review){
 const {answer:a,moveIssues}=review;
 if(item.setupDiscussion||!['finish','next','info','continue'].includes(item.kind)||
    a.phase!=='human'||a.quiet||a.nextPlayer||a.proposal?.trim()||a.steps?.length||
    a.cards?.selected?.length||!a.message?.trim())return review;
 if(!a.confirmationQuestion&&!moveIssues.some(i=>i.revision===item.revision+1&&i.severity==='warning'))return review;
 return {...review,answer:{...a,phase:'input',turnOwner:'human'}};
}
