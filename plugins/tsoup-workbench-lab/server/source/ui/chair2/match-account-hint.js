// Match identity remains pinned; signing in elsewhere cannot resume this table.
export function matchAccountHint(state){
 if(!state || state.signedIn || state.sessionClosed || !(state.revision>0) || ['lobby','preparing','finished'].includes(state.phase))return '';
 return state.aiProvider==='claude'
  ? 'This match requires Claude. Sign in with Claude to continue.'
  : 'This match requires ChatGPT. Sign in with ChatGPT to continue.';
}
