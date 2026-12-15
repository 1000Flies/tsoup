/* Ready follows the actual logo geometry and the existing entry readiness. */
(()=>{
 const phone=document.getElementById('phoneArt'),desktop=phone?null:document.getElementById('stage'),scene=desktop||phone,logo=document.getElementById(desktop?'logo':'phoneLogo');
 if(!scene||!logo||document.body.classList.contains('computer-controller')||(phone&&parent!==window&&new URLSearchParams(location.search).get('desktop')==='1'))return;
 const button=document.createElement('button');button.type='button';button.id='sceneEnter';button.hidden=true;button.setAttribute('aria-label','Ready — Enter tsoup!');
 const light=document.createElement('img');light.src='/tsoup/assets/ready-light.png';light.alt='READY';light.className='entry-ready';light.draggable=false;button.append(light);document.body.append(button);
 let decoded=false;
 function position(){const r=logo.querySelector('img').getBoundingClientRect();const w=desktop?Math.min(220,Math.max(120,r.width*184/581.82)):Math.min(110,Math.max(64,r.width*80/173.12));light.style.width=w+'px';light.style.left=(r.left+r.width/2)+'px';light.style.top=Math.min(innerHeight-w/3-12,r.bottom+18)+'px';}
 function sync(){const visible=decoded&&!logo.disabled&&scene.classList.contains('ready')&&(desktop?scene.dataset.state==='open':!scene.classList.contains('closed')&&!scene.classList.contains('entering'));if(visible)position();button.hidden=!visible;}
 button.onclick=e=>{e.stopPropagation();if(logo.disabled||button.hidden)return;button.hidden=true;logo.click();};
 document.addEventListener('click',e=>{if(button.hidden||logo.contains(e.target)||button.contains(e.target))return;button.click();},true);
 new MutationObserver(sync).observe(scene,{attributes:true,attributeFilter:['class','data-state']});
 new MutationObserver(sync).observe(logo,{attributes:true,attributeFilter:['disabled','style']});
 window.addEventListener('resize',()=>requestAnimationFrame(sync));
 light.decode().then(()=>{decoded=true;sync();}).catch(()=>{});
})();
