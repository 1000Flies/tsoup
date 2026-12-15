const scene=document.getElementById('phoneArt'),art=document.getElementById('phoneRelief'),logo=document.getElementById('phoneLogo'),app=document.getElementById('phoneApp');
const embedded=parent!==window&&new URLSearchParams(location.search).get('desktop')==='1';
if(embedded){document.body.classList.add('computer-controller');sessionStorage.setItem('tsoup-phone-entered','1');}
const upper=art.querySelector('.phone-upper'),lower=art.querySelector('.phone-lower');
const reduced=matchMedia('(prefers-reduced-motion: reduce)'),mix=(a,b,t)=>a+(b-a)*t;
let entered=false,moving=false,frame=0,g;
function geometry(){
 const previousLandscape=g?.landscape;
 const w=document.documentElement.clientWidth,h=window.innerHeight,s=Math.max(w/1672,h/941),ox=(w-1672*s)*.7465,oy=(h-941*s)*.7,yr=Math.max(0,Math.min(w,ox+1216*s));
 // Same diagonal band and SC03 artwork. The final band is at the top of the handset.
 const endS=w/1672,endX=w*.42,nx=endX/endS,mid=745-nx*.145;
 g={w,h,s,ox,oy,yr,endS,endX,endY:48,endOy:48-mid*endS,startW:Math.min(yr*.66,w*.72),endW:Math.min(w*.43,250)};
 g.landscape=matchMedia('(orientation: landscape) and (min-width: 560px)').matches;
 if(g.landscape){const safe=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--phone-safe-left'))||0,rail=88+safe;g.rail=rail;g.endS=h/1672;g.endX=safe+44;g.endY=h/2;g.endW=Math.min(h*.21,82);g.squeeze=.76;g.endOx=g.endX-(745-836*.145)*g.endS*g.squeeze;g.endOy=h;}
 paint(entered?1:0);
 if(entered&&previousLandscape!==g.landscape){window.scrollTo({top:0,behavior:'instant'});for(const id of ['phoneMatch','phoneInput'])document.getElementById(id)?.scrollTo({top:0,behavior:'instant'});document.dispatchEvent(new Event('tsoup-phone-layout'));}
}
function paint(p){
 if(!g)return;const q=1-Math.pow(1-p,4);
 art.querySelector('.band-interior').style.opacity=String(Math.pow(q,24));
 const scale=mix(g.s,g.endS,q),x=mix(g.ox,g.landscape?g.endOx:0,q),y=mix(g.oy,g.endOy,q);
 art.style.transform=`translate3d(${x}px,${y}px,0) scaleX(${g.landscape?mix(1,g.squeeze,q):1}) rotate(${g.landscape?-90*q:0}deg) scale(${scale})`;
 upper.style.transform=`translateY(${-1000*(1-q)}px)`;lower.style.transform=`translateY(${1000*(1-q)}px)`;
 scene.style.height=mix(g.h,g.landscape?g.h:96,q)+'px';scene.style.width=mix(g.w,g.landscape?g.rail:g.w,q)+'px';
 const width=mix(g.startW,g.endW,q);
 const angle=g.landscape?-90-Math.atan(Math.tan(8*Math.PI/180)*g.squeeze)*180/Math.PI:-8;
 logo.style.transform=`translate3d(${mix(g.yr*.5,g.endX,q)}px,${mix(g.h*.445,g.endY,q)}px,0) rotate(${angle*q}deg) scale(${width/1024}) translate(-50%,-50%)`;
}
function finish(){cancelAnimationFrame(frame);moving=false;entered=true;scene.classList.remove('entering');scene.classList.add('closed');document.body.classList.add('phone-entered');app.inert=false;paint(1);logo.setAttribute('aria-label','tsoup!');try{sessionStorage.setItem('tsoup-phone-entered','1');}catch{}document.dispatchEvent(new Event('tsoup-phone-entered'));}
function enter(){if(entered){const target=g.landscape?document.getElementById('phoneMatch'):window;target.scrollTo({top:0,behavior:reduced.matches?'instant':'smooth'});return;}if(moving)return;if(reduced.matches){finish();return;}moving=true;scene.classList.add('entering');const start=performance.now();const tick=now=>{const p=Math.min(1,(now-start)/1400);paint(p);if(p<1)frame=requestAnimationFrame(tick);else finish();};frame=requestAnimationFrame(tick);}
logo.addEventListener('click',enter);
window.addEventListener('resize',()=>{if(moving)finish();geometry();});
reduced.addEventListener('change',()=>{if(moving&&reduced.matches)finish();});
Promise.all([...scene.querySelectorAll('img')].map(img=>img.decode())).then(()=>{geometry();scene.classList.add('ready');logo.disabled=false;let resume=false;try{resume=sessionStorage.getItem('tsoup-phone-entered')==='1';}catch{}if(resume)finish();}).catch(()=>{document.body.classList.add('phone-art-failed');finish();});
