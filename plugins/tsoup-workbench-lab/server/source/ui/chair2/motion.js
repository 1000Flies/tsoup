(() => {
 'use strict';
 const stage=document.querySelector('#stage'),face=document.querySelector('.relief'),upper=document.querySelector('.upper-group'),lower=document.querySelector('.lower'),logo=document.querySelector('#logo'),ui=document.querySelector('#interface'),panel=document.querySelector('#panel');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const edges=[[0,676,814],[100,659,801],[330,622,772],[520,592,748],[850,539,708],[1150,490,669],[1248,474,657],[1390,448,639],[1672,397,602]];
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t,smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
 const ease=x=>1-Math.pow(1-clamp(x,0,1),4)*(1+4*clamp(x,0,1));
 let g,elapsed=0,shift=0,target=0,animation=0,shiftAnimation=0,entered=false,layoutQueued=0,tableTransition=null;
 const logoRatio=()=>{const image=logo.querySelector('img');return image.naturalWidth/image.naturalHeight||1681/423;};
 function band(x){x=clamp(x,0,1672);let i=0;while(i<edges.length-2&&edges[i+1][0]<x)i++;const a=edges[i],b=edges[i+1],p=(x-a[0])/(b[0]-a[0]);return{top:mix(a[1],b[1],p),bottom:mix(a[2],b[2],p)}}
 function mid(x){const b=band(x);return (b.top+b.bottom)/2}
 function geometry(){const w=stage.clientWidth,h=stage.clientHeight,s=Math.max(w/1672,h/941),ox=(w-1672*s)*.7465,oy=(h-941*s)*.70,yr=clamp(ox+1216*s,0,w),narrow=1-smooth((w/h-.65)),startW=Math.min(yr*mix(.50,.70,narrow),h*1.3),endX=yr*.421,nx=(endX-ox)/s,b=band(nx),angle=Math.atan((mid(nx+75)-mid(nx-75))/150),depth=(b.bottom-b.top)*s*Math.cos(angle),endW=Math.min(depth*.44*logoRatio(),startW*mix(.69,.77,narrow),w*.65);g={w,h,s,ox,oy,startX:yr*.5,startY:h*.445,startW,endX,endY:oy+s*mid(nx),endW,angle,up:Math.max(0,oy/s+band(-ox/s).bottom+6),down:Math.max(0,(h-oy)/s-band((w-ox)/s).top+6)};paint();requestSpace()}
 function paint(){if(!g)return;const a=ease(elapsed/1640),b=ease((elapsed-95)/1565),p=ease((elapsed-25)/1595);face.style.transform=`translate3d(${g.ox}px,${g.oy+shift}px,0) scale(${g.s})`;upper.style.transform=`translate3d(0,${-g.up*(1-a)}px,0)`;lower.style.transform=`translate3d(0,${g.down*(1-b)}px,0)`;face.querySelector('.band-interior').style.opacity=String(Math.pow(Math.min(a,b),24));const w=g.startW*Math.pow(g.endW/g.startW,p);logo.style.transform=`translate3d(${mix(g.startX,g.endX,p)}px,${mix(g.startY,g.endY,p)+shift}px,0) rotate(${g.angle*smooth(p)}rad) scale(${w/1024}) translate(-50%,-50%)`;stage.style.setProperty('--art-shift',shift+'px');}
 function moveSpace(next,instant=false){if(tableTransition){target=next;return;}if(Math.abs(next-target)<.3&&!instant)return;cancelAnimationFrame(shiftAnimation);target=next;const from=shift,start=performance.now();if(instant||reduced.matches){shift=target;paint();return}const tick=now=>{const p=clamp((now-start)/760,0,1);shift=mix(from,target,ease(p));paint();if(p<1)shiftAnimation=requestAnimationFrame(tick);else stage.dispatchEvent(new Event('space-settled'))};shiftAnimation=requestAnimationFrame(tick)}
 function space(){
 layoutQueued=0;if(!g||!entered)return;
 alignOpponents();
 const contentTop=Math.ceil(ui.querySelector('header').getBoundingClientRect().bottom+22);
 if(panel.style.top!==contentTop+'px')panel.style.top=contentTop+'px';
 const back=document.querySelector('#backRoute');
 if(back){back.style.left=Math.max(4,panel.getBoundingClientRect().left-60)+'px';back.style.top=(contentTop-1)+'px';}
 const rect=panel.getBoundingClientRect(),content=document.querySelector('#content'),natural=content.getBoundingClientRect().height;
 const view=content.querySelector('[data-view]:not([hidden])')||content;
 // Every visible column shares the same scroll viewport above the diagonal.
 const layout=view.querySelector('.split,.help-layout');
 const columns=layout?[...layout.children].filter(e=>!e.hidden&&e.getBoundingClientRect().width):[];
 const boxes=columns.map(e=>e.getBoundingClientRect());
 const bounds=boxes.length?{left:Math.min(...boxes.map(r=>r.left)),right:Math.max(...boxes.map(r=>r.right))}:rect;
 const edge=Math.min(band((bounds.right-g.ox)/g.s).top,band((bounds.left-g.ox)/g.s).top)*g.s+g.oy;
 const logoBottom=g.endY+(Math.abs(Math.sin(g.angle))*g.endW+Math.cos(g.angle)*g.endW/logoRatio())/2;
 const maxShift=Math.max(0,Math.min(g.s*350,g.h-58-logoBottom));
 let need=rect.top+natural+30-edge;
 const next=clamp(need,0,maxShift),available=Math.max(92,edge+next-rect.top-25);
 if(!panel.style.maxHeight||Math.abs(parseFloat(panel.style.maxHeight)-available)>.3)panel.style.maxHeight=available+'px';stage.dataset.room=next>8?'expanded':'rest';moveSpace(next);
 }

 function alignOpponents(){
  const cards=[...document.querySelectorAll('.opponent-card')].filter(e=>e.checkVisibility());
  const selectors=[':scope > h2',':scope > .field',':scope > p','.opponent-voice > .field','.opponent-voice > [role=status]:first-of-type','.opponent-voice > .actions'];
  for(const selector of selectors){
   const groups=new Map();
   for(const card of cards){const el=card.querySelector(selector);if(!el||el.hidden)continue;el.style.minHeight='0px';const row=Math.round(card.getBoundingClientRect().top);if(!groups.has(row))groups.set(row,[]);groups.get(row).push(el);}
   for(const items of groups.values()){const height=Math.max(...items.map(e=>e.getBoundingClientRect().height));for(const el of items)el.style.minHeight=height+'px';}
  }
 }

 function requestSpace(){if(!layoutQueued)layoutQueued=requestAnimationFrame(space)}
 function finish(){cancelAnimationFrame(animation);elapsed=1660;entered=true;stage.dataset.state='closed';paint();ui.inert=false;ui.classList.add('visible');logo.setAttribute('aria-label','tsoup! — Home');try{sessionStorage.setItem('tsoup-entered','1')}catch{}requestSpace();stage.dispatchEvent(new Event('entered'));}
 function start(){if(stage.dataset.state==='moving')return;if(entered){window.chairApp?.goHome();return}if(reduced.matches){finish();return}stage.dataset.state='moving';const startAt=performance.now();const step=now=>{elapsed=clamp(now-startAt,0,1660);paint();if(elapsed<1660)animation=requestAnimationFrame(step);else finish()};animation=requestAnimationFrame(step)}
 function replay(){cancelAnimationFrame(animation);cancelAnimationFrame(shiftAnimation);ui.inert=true;ui.classList.remove('visible');entered=false;elapsed=0;shift=target=0;stage.dataset.state='open';logo.setAttribute('aria-label','tsoup! — Enter');paint();logo.focus({preventScroll:true});}
 function tween(duration,draw){return new Promise(resolve=>{let frame,done=false;const started=performance.now();const finish=()=>{if(done)return;done=true;cancelAnimationFrame(frame);clearTimeout(timer);draw(1);resolve();};const tick=now=>{if(done)return;const p=clamp((now-started)/duration,0,1);if(p===1||reduced.matches){finish();return;}draw(p);frame=requestAnimationFrame(tick);};const timer=setTimeout(finish,duration+120);frame=requestAnimationFrame(tick);});}
 function toTable(commit){
  if(tableTransition)return tableTransition;
  if(reduced.matches||!entered||document.body.classList.contains('art-failed')){commit();requestSpace();return Promise.resolve();}
  cancelAnimationFrame(animation);cancelAnimationFrame(shiftAnimation);
  const from=shift;ui.inert=true;ui.classList.remove('visible');logo.disabled=true;stage.classList.add('table-transition');stage.dataset.state='table-opening';
  tableTransition=(async()=>{let impact;
   try{
    await tween(320,p=>{elapsed=1660*(1-p);shift=from*(1-ease(p));paint();});
    commit();space();stage.dataset.state='table-closing';
    await tween(450,p=>{elapsed=1660*p;shift=target*ease(p);paint();if(p>.84&&!impact&&!reduced.matches){
     impact=stage.animate([{transform:'translate(0,0) rotate(0)'},{transform:'translate(0,4px) rotate(.13deg)',offset:.16},{transform:'translate(-2px,-2px) rotate(-.09deg)',offset:.34},{transform:'translate(1px,1px) rotate(.04deg)',offset:.55},{transform:'translate(0,0) rotate(0)'}],{duration:220,easing:'ease-out'});
    }});
    if(impact){if(reduced.matches)impact.cancel();await impact.finished.catch(()=>{});}
   }finally{impact?.cancel();tableTransition=null;elapsed=1660;shift=target;paint();stage.classList.remove('table-transition');stage.dataset.state='closed';ui.inert=false;ui.classList.add('visible');logo.disabled=false;requestSpace();stage.dispatchEvent(new Event('table-entered'));}
  })();return tableTransition;
 }
 logo.addEventListener('click',start);document.querySelector('#replay')?.addEventListener('click',replay);
 let focusTimer;
 function keepFocusedField(){
  const active=document.activeElement;
  if(!panel.contains(active)||!active.matches('input,textarea,select'))return;
  const r=active.getBoundingClientRect(),p=panel.getBoundingClientRect();
  const sticky=active.closest('#ruleQuestions')?.querySelector('.question-actions');
  const cover=sticky&&getComputedStyle(sticky).position==='sticky'?sticky.getBoundingClientRect().height:0;
  const top=p.top+cover+28,bottom=p.bottom-16;
  if(r.top<top||r.bottom>bottom){panel.scrollTop+=r.top-top;}
 }
 new ResizeObserver(()=>{geometry();requestAnimationFrame(keepFocusedField);clearTimeout(focusTimer);focusTimer=setTimeout(keepFocusedField,820)}).observe(stage);new ResizeObserver(requestSpace).observe(document.querySelector('#content'));
 const routeBar=document.querySelector('#routeBar');if(routeBar)new ResizeObserver(requestSpace).observe(routeBar);
 new ResizeObserver(requestSpace).observe(ui.querySelector('header'));
 window.addEventListener('resize',requestSpace);
 new MutationObserver(requestSpace).observe(document.querySelector('[data-view=opponent]'),{childList:true,subtree:true,characterData:true});
 reduced.addEventListener('change',()=>{if(reduced.matches){if(stage.dataset.state==='moving')finish();moveSpace(target,true)}});
 document.fonts.ready.then(requestSpace);
 Promise.all([...document.querySelectorAll('.relief img,#logo img')].map(i=>i.decode())).then(()=>{geometry();stage.classList.add('ready');stage.dataset.state='open';logo.disabled=false;let resumed=false;try{resumed=sessionStorage.getItem('tsoup-entered')==='1'}catch{}if(resumed)finish()}).catch(()=>{document.body.classList.add('art-failed');geometry();finish();document.querySelector('#live').textContent='The artwork could not load. The application remains available.'});
 window.chairMotion={space:requestSpace,replay,enter:start,toTable,get state(){return{entered,transitioning:!!tableTransition,shift,target,...g}}};
})();
