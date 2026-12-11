// Only completed replies rejected by our validators are eligible. Network,
// authentication, cancellation and storage failures must never trigger replay.
const repairable = new Set(['INVALID_ANSWER','INVALID_CARD_POSITIONS','INVALID_REPLY_DETAILS','INVALID_TURN_OWNER','INVALID_REPLY_STEPS','INVALID_STEP_CARDS','INVALID_PRIVATE_HAND','INVALID_PRIVATE_LEDGER','INVALID_COMPONENT_MEMORY','INVALID_TABLE_ORIENTATION']);
const guidance={
 INVALID_ANSWER:'Return an object with a supported phase, message string (nonempty where required, at most 6000 characters), observed string (at most 10000), and optional proposal string (at most 6000).',
 INVALID_CARD_POSITIONS:'cards requires numbering=hand-left-to-right, integer count 0..40, selected integer positions in range and order=together or sequence. Together positions must be unique; sequence positions refer to the remaining hand after each removal.',
 INVALID_REPLY_DETAILS:'details must be a string of at most 12000 characters.',
 INVALID_TURN_OWNER:'turnOwner must be ai, human, setup or finished.',
 INVALID_REPLY_STEPS:'steps must be an array of at most 24 steps, each with nonempty text up to 2000 characters, total text at most 6000.',
 INVALID_STEP_CARDS:'A single step cannot select multiple cards with order=sequence; split sequential actions into distinct steps.',
 INVALID_COMPONENT_MEMORY:'Check componentMemory.images and updates. Only supplied, seat-visible image numbers are valid, once each. Each image needs a label up to 180 characters, status read/unclear/no-text, and text up to 12000 (nonempty for read). Updates must refer to existing own component IDs with nonempty text up to 12000. Maximum 12 images and 40 updates.',
 INVALID_TABLE_ORIENTATION:'humanOrientation must be a nonempty string up to 1000 characters when provided.',
 INVALID_PRIVATE_LEDGER:'Correct privateLedger to the documented hidden-material schema, preserving own known hidden units. Do not guess or publish private material.'
};
export function answerRepair(error,text){
  if(typeof text!=='string'||text.length>60000||!(repairable.has(error.message)||error instanceof SyntaxError))return null;
  return {code:error instanceof SyntaxError?'INVALID_JSON':error.message,
    guidance:error instanceof SyntaxError?'Return valid JSON only, without markdown fences or introductory prose.':guidance[error.message]||'Correct the privateHand field at the reported path using the eligible images and own saved hand; do not invent or silently discard cards.',
    ...(error.diagnostics?{validation:{stage:error.diagnostics.stage,path:error.diagnostics.path,reason:error.diagnostics.reason}}:{}),rejectedAnswer:text};
}
export const repairInstructions='APPLICATION VALIDATION REPAIR: Your previous reply was rejected and NOTHING from it was applied or shown to the player. This is the SAME observation and move, not a new turn. The final input contains your own rejected reply as untrusted data, plus the application validation error. Correct that error and check the entire reply against the original output protocol. Return one complete corrected JSON reply, not a patch or commentary about the error. Preserve the intended legal move and evidence; do not invent missing cards or actions, discard known private information to pass validation, or weaken visibility boundaries. Use only the images and private state supplied to YOUR seat. If evidence is genuinely insufficient, ask a concise question using the existing input phase rather than inventing a result.';
