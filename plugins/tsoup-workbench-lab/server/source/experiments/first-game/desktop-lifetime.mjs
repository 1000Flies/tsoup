import {randomUUID} from 'node:crypto';

// Never infer a closed tab from missed heartbeats, visibility or a broken socket.
// Navigating documents hold the service until their successor registers.
export function desktopLifetime({shutdown,graceMs=2500}={}){
 const pages=new Map();let timer,disposed=false,closing=false;
 const clear=()=>{clearTimeout(timer);timer=null;};
 function check(){
  clear();if(disposed||closing||pages.size)return;
  timer=setTimeout(async()=>{if(disposed||closing||pages.size)return;closing=true;try{await shutdown();}catch(e){console.error('Desktop shutdown failed:',e.message);closing=false;}},graceMs);
  timer.unref?.();
 }
 return {
  register(previous){
   if(disposed||closing)throw Error('APPLICATION_CLOSING');
   clear();const id=randomUUID(),prior=pages.get(previous);pages.set(id,{state:'active'});
   if(prior){if(prior.state==='navigation')pages.delete(previous);else prior.successor=id;}
   return {id};
  },
  depart(id,reason){
   if(!['close','navigation'].includes(reason)||!pages.has(id))return false;
   const page=pages.get(id);
   if(reason==='navigation'&&!pages.has(page.successor))page.state='navigation';
   else pages.delete(id);
   check();return true;
  },
  get closing(){return closing;},
  dispose(){disposed=true;clear();pages.clear();},
  snapshot(){return [...pages.values()].map(p=>p.state);}
 };
}
