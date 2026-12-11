// pageswap is emitted for document navigation/reload, but not ordinary tab close.
// pagehide alone cannot distinguish these cases. On older browsers, keep the
// service running rather than risk interrupting a reload or an active match.
export function desktopLifetime(){
 let id=null,navigating=false,departed=false,suspended=false,registration;
 const supported='onpageswap' in window;
 const key='tsoup-desktop-document';
 let previous;try{previous=sessionStorage.getItem(key);}catch{}
 async function register(){
  const response=await fetch('/pc/desktop/register',{method:'POST',headers:{'Content-Type':'application/json','x-game-desktop':'1'},body:JSON.stringify({previous})});
  if(!response.ok)throw Error('Desktop registration failed');
  const receipt=await response.json();id=receipt.id;previous=id;try{sessionStorage.setItem(key,id);}catch{}
  if(departed)leave();
 }
 function leave(){
  if(!id)return;
  const reason=(!supported||navigating||suspended)?'navigation':'close';
  const body=new Blob([JSON.stringify({id,reason})],{type:'application/json'});
  navigator.sendBeacon('/pc/desktop/depart',body);
 }
 addEventListener('pageswap',()=>{navigating=true;});
 addEventListener('pagehide',event=>{if(event.persisted)navigating=true;departed=true;leave();});
 addEventListener('pageshow',event=>{if(event.persisted){navigating=false;departed=false;suspended=false;registration=register().catch(()=>{});}});
 registration=register().catch(()=>{});
 return {get supported(){return supported;},get suspended(){return suspended;},suspend(){suspended=true;},ready:()=>registration};
}
