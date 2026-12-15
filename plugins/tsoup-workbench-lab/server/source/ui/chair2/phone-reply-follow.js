// Follow a new answer once, never a repeated state poll. Keep the desktop still.
export function phoneReplyFollower(){
 let pending=null,frame=0;
 const available=()=>pending&&document.visibilityState==='visible'&&!pending.closest('[inert]')&&pending.getClientRects().length;
 function show(){
   if(!available())return;
   cancelAnimationFrame(frame);
   frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(()=>{
     if(!available())return;
     const pane=document.getElementById('phoneMatch');
     if(pane&&matchMedia('(orientation: landscape) and (min-width: 560px)').matches){
       const top=Math.max(0,pane.scrollTop+pending.getBoundingClientRect().top-pane.getBoundingClientRect().top-8);
       pending=null;pane.scrollTo({top,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});return;
     }
     const header=document.getElementById('phoneArt');
     const inset=header?.getClientRects().length?Math.max(0,header.getBoundingClientRect().bottom):0;
     const top=Math.max(0,window.scrollY+pending.getBoundingClientRect().top-inset-12);
     pending=null;
     window.scrollTo({top,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
   });});
 }
 document.addEventListener('visibilitychange',show);
 document.addEventListener('tsoup-phone-entered',show);
 function followLayout(){const target=document.getElementById('currentReply');if(target&&!target.hidden){pending=target;show();}}
 document.addEventListener('tsoup-phone-layout',followLayout);
 // Mobile viewport layout can settle after the window resize event. Observe the
 // actual reading pane so rotation cannot leave the step heading above its edge.
 const pane=document.getElementById('phoneMatch');
 if(pane&&typeof ResizeObserver!=='undefined'){
   let width=0,height=0;
   new ResizeObserver(([entry])=>{
     const box=entry.contentRect,changed=box.width!==width||box.height!==height;
     width=box.width;height=box.height;
     if(changed&&document.body.classList.contains('phone-entered')&&matchMedia('(orientation:landscape) and (min-width:560px)').matches)followLayout();
   }).observe(pane);
 }
 return target=>{pending=target;show();};
}
