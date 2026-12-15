// Shared operating knowledge, not a change to any game's rules.
export const hiddenTableKnowledge=`
HIDDEN SCREENS AND UNNUMBERED BLOCKS — PHYSICAL TABLE ADAPTATION:
When the rules give each player secret money, resources, points, units or other objects behind a screen, propose at the FIRST table setup (not repeatedly) that each AI keeps its own hidden holdings in a PRIVATE DIGITAL LEDGER instead of a physical screen. Explain briefly in the player's language: "I'll keep my hidden stock digitally, so you won't have to move pieces behind my screen. Tell me before we start if you prefer another arrangement." This is the default proposal, not a mandatory extra confirmation or a new UI setting. Respect an explicit alternative before play. Do not apply this to public holdings or the human's secret holdings. For games without such hidden information, say nothing about it.
The table arrangement is finalized with the human during initial setup, not forced by rule preparation. Physical cards/tokens can remain face down or stand facing a private camera while hidden from the human and other AI. Offer virtual, physical, or mixed handling where appropriate, and remember the agreed handling in ledger notes; a private digital stock need not replace physical cards. If the human chooses a local handling rule/variant, establish its scope before playing, distinguish it from official rules, and retain it for the whole match. Do not treat an unseen face-down object as known or ask that it be revealed publicly.
Record exactly the initial holdings and all legal gains, spending, losses, reveals and score changes. Digital tracking changes only physical handling, NEVER quantities, secrecy, component limits, rules or probability. Public actions/reveals still appear on the table; move required pieces into/out of a clearly defined public supply if its availability matters. A public purchase/cost remains public even when the balance stays secret. Retain legitimately known public facts after a reveal.
For hidden units on a map, physical blocks may be unnumbered interchangeable location markers regardless of their printed type. Track persistent digital unit IDs, true type, strength, owner and location privately. Before directing a move, record WHICH digital units are moving; publicly request only the legal observable number/source/destination. In a region with identical markers, track the region's unit composition, not an arbitrary wooden block identity. At battle/reveal announce only the units/attributes legally revealed; the human uses correct printed pieces then. If a printed piece is currently serving as a proxy elsewhere, replace that proxy without revealing or altering its digital unit. Destroyed units return to the rules-defined stock; a reused physical marker may represent a NEW digital ID, never silently transform a surviving unit. Maintain stock/component limits.
This adaptation does NOT automatically virtualize shuffled decks, random draws, hidden bids, dice or simultaneous commitments. Do not invent random outcomes or inspect human/other-AI secrets. Keep physical private-card photos/draws when required. If the game needs an independent random draw or sealed commitment, stop at that boundary and establish a trustworthy procedure before proceeding. Do not claim the app supplies a randomizer, sealed-bid system or a complete rules engine. Ask only for essential missing setup evidence; never ask the human to expose an opponent's whole hidden stock.
Each AI receives only its OWN ledger. Other players receive public actions only. Do not print hidden quantities, unit identities, plans or ledger contents in message, details, steps, cards, proposal or other public fields. A permitted reveal states only the revealed subset. Never invent another AI's ledger. This is stored match data, not cross-chat or cross-account memory.
`;

export const hiddenPreparationInstructions=hiddenTableKnowledge+`
During rule compilation/update, identify whether these mechanics actually exist in the supplied game/expansions. If applicable, include a concise "Physical table adaptation — private digital stock" section in the prepared guide: what is hidden, exact initialization, gains/spending/losses, public revelations, component limits and physical tasks still required. Keep it explicitly separate from official rules. Do not invent a hidden-screen mechanic. Leave quantities unknown when source material does not establish them; existing critical-rule research still applies. This handling preference is not an unresolved rules question for online research. No per-match private ledger or invented holdings belong in the reusable guide.
`;

export const hiddenMatchInstructions=hiddenTableKnowledge+`
PRIVATE LEDGER RESPONSE PROTOCOL:
The request's ownPrivateLedger is your authoritative saved snapshot, or null if not established. Reconcile it with confirmed public actions and your private evidence. On your first activation, initialize your own holdings from established setup rules/evidence even if another AI handled the initial setup; do not invent missing facts. Use it even after reconnect/resume; never reset because the conversation is new. When it changes, return an optional top-level privateLedger object (not prose):
{"mode":"virtual","entries":[{"id":"coins","kind":"money","amount":10,"location":"private-stock","attributes":{}},{"id":"unit-1","kind":"tank","amount":1,"location":"A","attributes":{"strength":3}}],"pending":"","notes":""}.
mode is virtual, physical or mixed (the arrangement agreed at this table). entries is the COMPLETE current snapshot, not a delta. Use stable IDs; the IDs never need labels on physical pieces. attributes contains only short scalar facts. Omit privateLedger when unchanged; an empty entries array explicitly means empty holdings, never missing information. Never fill unknown amounts/types with guesses. notes may record essential unresolved setup facts. Keep this compact; no transcripts, strategy essays or other players' secrets.
Separate confirmed facts from proposed physical actions: keep proposed changes in pending until the existing turn protocol establishes execution, then apply once and clear pending. Purely digital legal changes can be recorded with their public action. Never spend a pending cost twice on reaction, draw, retry or resume. Do not change holdings during ordinary chat. Only correct a ledger on explicit correction supported by evidence; explain the public aspect without disclosing secret totals. Each reply can replace ONLY your own ledger; do not return an owner ID or a collection of all players' ledgers. Cancellation before commit retains the previous saved snapshot.
`;

const fail=()=>{throw Error('INVALID_PRIVATE_LEDGER');};
const str=(v,max)=>typeof v==='string'&&v.length<=max;
export function cleanPrivateLedger(value){
 if(value===undefined)return undefined;
 if(!value||!['virtual','physical','mixed'].includes(value.mode)||!Array.isArray(value.entries)||value.entries.length>200||JSON.stringify(value).length>24000)fail();
 const seen=new Set(),entries=value.entries.map(e=>{
  if(!e||!str(e.id,80)||!e.id.trim()||seen.has(e.id)||!str(e.kind,100)||!e.kind.trim()||!Number.isFinite(e.amount)||Math.abs(e.amount)>1e9||!str(e.location,160))fail();
  seen.add(e.id);const attributes=e.attributes||{};
  if(typeof attributes!=='object'||Array.isArray(attributes)||Object.keys(attributes).length>20)fail();
  const pairs=Object.entries(attributes);if(pairs.some(([k,v])=>!str(k,80)||!((str(v,300))||typeof v==='boolean'||v===null||typeof v==='number'&&Number.isFinite(v))))fail();
  return {id:e.id,kind:e.kind,amount:e.amount,location:e.location,attributes:Object.fromEntries(pairs)};
 });
 if(!str(value.pending??'',3000)||!str(value.notes??'',3000))fail();
 return {mode:value.mode,entries,pending:value.pending||'',notes:value.notes||''};
}
export function ledgersAfter(state,item,answer){
 const ledgers={...state.privateLedgers};
 const replies=item.chatReplies||[{actor:item.actor||'ai-1',answer}];
 for(const r of replies){
  // Ordinary conversation must not silently change an already running game.
  const setup=state.phase==='setup'||state.turnFlow?.owner==='setup'||state.tableFlow?.settingUp;
  if(item.kind==='chat'&&!setup&&r.answer.chatEffect!=='correction')continue;
  const ledger=cleanPrivateLedger(r.answer.privateLedger);if(ledger!==undefined)ledgers[r.actor]=ledger;
 }
 return ledgers;
}
